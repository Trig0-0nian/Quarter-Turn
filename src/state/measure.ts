import { detectAxisOrder, estimateGyro, type EstimateResult } from '../core/estimate';
import { FloorBelief } from '../core/belief';
import { nextTurn, observe, type TurnAdvice } from '../core/planner';
import type { MotionSample } from '../core/phone';
import type { MeasurePhase } from '../core/schema';
import { TABLES, type TableKind, type TableSpec } from '../core/table';

export interface RawMotion {
  t: number;
  a: number;
  b: number;
  g: number;
  ax: number;
  ay: number;
  az: number;
}

export interface MeasuredReading {
  a: number;
  w: number;
  se: number;
}

export interface MeasureState {
  phase: MeasurePhase;
  spec: TableSpec;
  estimate: EstimateResult;
  swings: number;
  readings: MeasuredReading[];
  advice: TurnAdvice | null;
  /** Total turn since the first reading, radians. */
  turned: number;
  /** Where the present turn should end, or null. */
  target: number | null;
  /** Samples per second, as they really arrive. */
  rate: number;
}

const wait: EstimateResult = { state: 'waiting', swings: [], need: 4 };
const DEG = Math.PI / 180;
/** Swings that end a reading by themselves. */
export const FULL_SWINGS = 7;

/**
 * One table being measured, whatever the samples come from: this phone, a phone
 * across the room, or a practice table.
 */
export class MeasureSession {
  samples: MotionSample[] = [];
  private raw: RawMotion[] = [];
  private order: 'xyz' | 'zxy' | null = null;
  private phase: MeasurePhase = 'setup';
  private spec: TableSpec;
  private estimate: EstimateResult = wait;
  private readings: MeasuredReading[] = [];
  private advice: TurnAdvice | null = null;
  private turned = 0;
  private target: number | null = null;
  private zBias = 0;
  private nextLook = 0;
  private calm = 0;
  private lastT = 0;
  private startedAt = 0;
  private listeners = new Set<() => void>();
  private state: MeasureState | null = null;
  /** Fired once per finished reading. */
  onReading: ((r: MeasuredReading, still: boolean) => void) | null = null;
  onPhase: ((p: MeasurePhase) => void) | null = null;
  /** Fired as the turn passes its target. */
  onTarget: (() => void) | null = null;
  /** Seconds of rocking without a swing before asking whether the table is still. */
  patience = 7;
  /** Correction for this phone's gyroscope, found with bank cards. 1 changes nothing. */
  gain = 1;

  constructor(kind: TableKind = 'cafe') {
    this.spec = TABLES[kind];
  }

  setSpec(s: TableSpec): void {
    this.spec = s;
    this.tell();
  }

  private go(p: MeasurePhase): void {
    if (this.phase === p) return;
    this.phase = p;
    this.state = null;
    this.onPhase?.(p);
    this.tell();
  }

  listen(): void {
    this.samples = [];
    this.raw = [];
    this.estimate = wait;
    this.calm = 0;
    this.nextLook = 0;
    this.startedAt = 0;
    this.phase = 'setup';
    this.go('listen');
  }

  restart(): void {
    this.readings = [];
    this.advice = null;
    this.turned = 0;
    this.target = null;
    this.samples = [];
    this.raw = [];
    this.estimate = wait;
    this.go('setup');
    this.tell();
  }

  turn(): void {
    if (!this.advice) return;
    this.target = this.turned + this.advice.turn;
    this.calm = 0;
    this.go('turning');
  }

  /** The table is where it should be. */
  arrived(): void {
    if (this.phase !== 'turning') return;
    this.target = null;
    this.listen();
  }

  acceptStill(): void {
    this.finish(0, 0.15);
  }

  /** Raw browser events, axes not yet certain. */
  feedRaw(r: RawMotion): void {
    this.raw.push(r);
    if (this.raw.length > 900) this.raw.shift();
    if (this.phase === 'listen' && this.raw.length % 20 === 0 && this.raw.length >= 40) {
      const next = detectAxisOrder(this.raw);
      if (next !== this.order) {
        this.order = next;
        this.samples = this.raw.map((q) => this.map(q));
      }
    }
    this.feed(this.map(r));
  }

  private map(r: RawMotion): MotionSample {
    const z = this.order === 'zxy';
    return { t: r.t, rx: (z ? r.b : r.a) * this.gain, ry: (z ? r.g : r.b) * this.gain, rz: z ? r.a : r.g, ax: r.ax, ay: r.ay, az: r.az };
  }

  feed(s: MotionSample): void {
    const dt = this.lastT ? Math.min(0.1, Math.max(0, s.t - this.lastT)) : 0;
    this.lastT = s.t;
    if (!this.startedAt) this.startedAt = s.t;
    this.samples.push(s);
    if (this.samples.length > 900) this.samples.splice(0, this.samples.length - 900);
    const quick = Math.hypot(s.rx, s.ry);

    if (this.phase === 'turning') {
      const before = this.turned;
      this.turned += (s.rz - this.zBias) * DEG * dt;
      const goal = this.target ?? 0;
      if ((before - goal) * (this.turned - goal) <= 0 && before !== this.turned) this.onTarget?.();
      const slow = Math.abs(s.rz - this.zBias) < 2 && quick < 2;
      this.calm = slow && Math.abs(goal - this.turned) < 3 * DEG ? this.calm + dt : 0;
      if (this.calm > 0.9) {
        this.arrived();
        return;
      }
    }
    if (this.phase === 'listen') {
      this.calm = quick < 0.6 ? this.calm + dt : 0;
      if (s.t >= this.nextLook) {
        this.nextLook = s.t + 0.2;
        this.look(s.t);
      }
      return;
    }
    if (s.t >= this.nextLook) {
      this.nextLook = s.t + 0.08;
      this.tell();
    }
  }

  private look(now: number): void {
    const e = estimateGyro(this.samples, this.spec, this.patience);
    this.estimate = e;
    if (e.state === 'reading' && e.reading.swings.length >= FULL_SWINGS && this.calm > 0.45) {
      this.take();
      return;
    }
    if (e.state === 'still' || (now - this.startedAt > 14 && e.state === 'waiting' && e.swings.length === 0)) {
      this.go('quiet');
      return;
    }
    this.tell();
  }

  /** Use what has been felt so far. Needs four swings. */
  take(): void {
    if (this.estimate.state !== 'reading') return;
    const r = this.estimate.reading;
    this.finish(r.w, r.se);
  }

  private finish(w: number, se: number): void {
    const rest = this.samples.filter((s) => Math.hypot(s.rx, s.ry) < 0.6);
    if (rest.length > 10) this.zBias = rest.reduce((a, s) => a + s.rz, 0) / rest.length;
    const reading = { a: this.turned, w, se };
    this.readings = [...this.readings.filter((r) => Math.abs(r.a - this.turned) > 0.5 * DEG), reading];
    const still = Math.abs(w) < 0.3;
    this.advice = still ? null : nextTurn(this.spec, { x: 0, y: 0, a: this.turned }, this.observations());
    this.onReading?.(reading, still);
    this.go(still ? 'still' : 'result');
    this.tell();
  }

  observations() {
    return this.readings.map((r) => observe(this.spec, { x: 0, y: 0, a: r.a }, r.w, r.se));
  }
  belief(): FloorBelief {
    return new FloorBelief(this.observations());
  }

  /** Take on the state of a session that runs on another device. */
  adopt(p: { phase: MeasurePhase; spec: TableSpec; turned: number; target: number | null; readings: MeasuredReading[] }): void {
    if (p.phase === 'listen' && this.phase !== 'listen') {
      this.samples = [];
      this.estimate = wait;
    }
    const fresh = p.readings.length !== this.readings.length;
    this.spec = p.spec;
    this.phase = p.phase;
    this.turned = p.turned;
    this.target = p.target;
    this.readings = p.readings;
    const last = p.readings[p.readings.length - 1];
    if (fresh) this.advice = last && Math.abs(last.w) >= 0.3 ? nextTurn(this.spec, { x: 0, y: 0, a: this.turned }, this.observations()) : null;
    this.tell();
  }
  /** Samples from another device: for the picture only, no decisions. */
  watch(list: readonly MotionSample[]): void {
    this.samples.push(...list);
    if (this.samples.length > 900) this.samples.splice(0, this.samples.length - 900);
    if (this.phase === 'listen') this.estimate = estimateGyro(this.samples, this.spec, 1e9);
    this.tell();
  }

  subscribe(l: () => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  read(): MeasureState {
    if (!this.state) {
      const s = this.samples;
      const n = Math.min(s.length, 60);
      const span = n > 10 ? s[s.length - 1].t - s[s.length - n].t : 0;
      this.state = {
        phase: this.phase,
        spec: this.spec,
        estimate: this.estimate,
        swings: this.estimate.state === 'reading' ? this.estimate.reading.swings.length : this.estimate.state === 'waiting' ? this.estimate.swings.length : 0,
        readings: this.readings,
        advice: this.advice,
        turned: this.turned,
        target: this.target,
        rate: span > 0 ? (n - 1) / span : 0,
      };
    }
    return this.state;
  }
  private tell(): void {
    this.state = null;
    this.listeners.forEach((l) => l());
  }
}
