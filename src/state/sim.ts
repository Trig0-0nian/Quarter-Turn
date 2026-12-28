import { Floor, type FloorKind } from '../core/floor';
import { createRng, hashSeed, type Rng } from '../core/rng';
import { Rocker, stopsFor, type Knock } from '../core/rocking';
import { BROWSER_PHONE, Hand, PhoneSensor, topSlope, type MotionSample } from '../core/phone';
import { estimateGyro, type EstimateResult } from '../core/estimate';
import type { Observation } from '../core/belief';
import { nextTurn, observe, type TurnAdvice } from '../core/planner';
import { glassFor, Glass, type Drink } from '../core/slosh';
import { FOOT_IDS, rockArm, TABLES, type FootId, type Pose, type TableKind, type TableSpec } from '../core/table';
import { nearestStill, STILL_MM } from '../core/wobble';
import type { Recipe } from '../core/shim';

export interface SimReading {
  pose: Pose;
  w: number;
  se: number;
}

export interface Shim {
  foot: number;
  mm: number;
  recipe: Recipe | null;
}

export type SeekStage = 'off' | 'rocking' | 'turning' | 'done' | 'stuck';

export interface Telemetry {
  kind: TableKind;
  floor: FloorKind;
  seed: number;
  pose: Pose;
  /** True signed wobble and gap, mm, shim included. */
  w: number;
  gap: number;
  still: boolean;
  lifted: FootId | null;
  moving: boolean;
  handOn: boolean;
  /** What the phone on the table makes of it. */
  phone: EstimateResult;
  readings: SimReading[];
  advice: TurnAdvice | null;
  nearest: { turn: number } | null;
  seek: SeekStage;
  seekTurns: number;
  shim: Shim | null;
  spilled: boolean;
  knocks: number;
}

type Listener = (t: Telemetry) => void;
const wait: EstimateResult = { state: 'waiting', swings: [], need: 4 };
export const SLIDE_LIMIT = 0.42;

/**
 * One table on one floor, live. Owns the clock, the physics, the glass, the
 * pretend phone and the search. Has no idea how it is drawn.
 */
export class TableSim {
  spec: TableSpec;
  floor: Floor;
  pose: Pose;
  rocker: Rocker;
  glass = new Glass();
  private drink: Drink = 'water';
  /** Stand something else on the table. It starts full. */
  setVessel(d: Drink): void {
    if (d === this.drink) return;
    this.drink = d;
    this.glass = glassFor(d);
    this.tell();
  }
  shim: Shim | null = null;
  time = 0;
  samples: MotionSample[] = [];
  readings: SimReading[] = [];
  knocks = 0;
  onKnock: ((k: Knock) => void) | null = null;
  onStill: (() => void) | null = null;
  /** Fired when a shim is lost because the table was moved. */
  onShimLost: (() => void) | null = null;
  reduced = false;
  /** Screw feet wound out, millimetres for legs A to D. Unlike a shim they go where the table goes. */
  feet: readonly number[] | null = null;
  /** Below 1 the world runs slower than the clock on the wall. */
  rate = 1;
  /** A drum turning inside a machine: turns a second, and how far its load is off centre in kilogram metres. */
  drive: { hz: number; load: number } | null = null;
  private turnOfDrum = 0;
  /** Every sample the phone on the table would report, turning included. */
  onSample: ((s: MotionSample) => void) | null = null;

  private rng: Rng;
  private sensor: PhoneSensor;
  private hand: Hand | null = null;
  private press: { dx: number; dy: number; force: number } | null = null;
  private spin = 0;
  private drift = { x: 0, y: 0 };
  private target: Pose | null = null;
  private dragging = false;
  private nextSample = 0;
  private nextTell = 0;
  private nextEstimate = 0;
  private estimate: EstimateResult = wait;
  private advice: TurnAdvice | null = null;
  private near: { turn: number } | null = null;
  private nearFor = '';
  private seekStage: SeekStage = 'off';
  private seekTurns = 0;
  private calmFor = 0;
  /** Rockings in a row that did not give a clear answer. */
  private unsure = 0;
  /** A deliberate rocking is under way, so "no movement" is an answer too. */
  private asked = false;
  private wasStill = false;
  private w = 0;
  private listeners = new Set<Listener>();
  private snapshot: Telemetry | null = null;

  constructor(kind: TableKind, floor: FloorKind, seed: number, pose: Pose = { x: 0, y: 0, a: 0 }) {
    this.spec = TABLES[kind];
    this.floor = new Floor(floor, seed);
    this.pose = pose;
    this.rng = createRng(hashSeed('sim', floor, seed, kind));
    this.sensor = new PhoneSensor(BROWSER_PHONE, this.rng, 0.05);
    this.rocker = new Rocker(this.spec, stopsFor(this.h, this.spec, this.pose));
    this.measure();
  }

  readonly h = (x: number, y: number): number => this.floor.h(x, y);

  reset(kind: TableKind, floor: FloorKind, seed: number, pose: Pose = { x: 0, y: 0, a: 0 }): void {
    this.spec = TABLES[kind];
    this.floor = new Floor(floor, seed);
    this.pose = pose;
    this.rng = createRng(hashSeed('sim', floor, seed, kind));
    this.sensor = new PhoneSensor(BROWSER_PHONE, this.rng, 0.05);
    this.shim = null;
    this.feet = null;
    this.readings = [];
    this.stopAll();
    this.clearTrace();
    this.advice = null;
    this.glass.refill();
    this.rocker = new Rocker(this.spec, stopsFor(this.h, this.spec, this.pose));
    this.wasStill = false;
    this.measure();
    this.tell();
  }

  /** Stand on another floor, or on the same one after somebody has pushed it about. */
  setFloor(floor: Floor): void {
    this.floor = floor;
    this.shim = null;
    this.readings = [];
    this.advice = null;
    this.clearTrace();
    this.rocker.move(stopsFor(this.h, this.spec, this.pose));
    this.measure();
  }

  /** A shove, as slope per second. Used when a table is set down. */
  kick(v: number): void {
    if (this.hand || this.press) return;
    this.rocker.v = this.rocker.s >= this.rocker.stops.s2 - 1e-9 ? -Math.abs(v) : Math.abs(v);
  }

  private lifts(): number[] | undefined {
    if (!this.shim && !this.feet) return undefined;
    const l = this.feet ? [...this.feet] : [0, 0, 0, 0];
    if (this.shim) l[this.shim.foot] += this.shim.mm;
    return l;
  }

  private measure(): void {
    const k = this.rocker.stops;
    this.w = (k.s2 - k.s1) * k.arm * 1000 * (k.pivot === 0 ? 1 : -1);
  }

  /** Recompute the gap after someone replaced the floor or the stops. */
  protected sync(): void {
    this.measure();
  }

  private restop(): void {
    this.rocker.move(stopsFor(this.h, this.spec, this.pose, this.lifts()));
    this.measure();
  }

  private clearTrace(): void {
    this.samples = [];
    this.estimate = wait;
  }

  private stopAll(): void {
    this.hand = null;
    this.press = null;
    this.spin = 0;
    this.drift = { x: 0, y: 0 };
    this.target = null;
    this.dragging = false;
    this.seekStage = 'off';
    this.seekTurns = 0;
  }

  get rockedByHand(): boolean {
    return !!this.hand;
  }
  get gap(): number {
    return Math.abs(this.w);
  }
  get isStill(): boolean {
    return this.gap < STILL_MM;
  }

  /** −1 to 1: where the table is between its two stops. */
  get sway(): number {
    const { s1, s2 } = this.rocker.stops;
    return s2 - s1 < 1e-7 ? 0 : ((this.rocker.s - s1) / (s2 - s1)) * 2 - 1;
  }

  // ---- what people do to it -------------------------------------------------

  /** Press down on the top at an offset from the centre, in the floor frame. */
  pushStart(dx: number, dy: number, force = 34): void {
    this.cancelSeek();
    this.press = { dx, dy, force: force * Math.pow(this.spec.mass / 14, 0.7) };
  }
  pushEnd(): void {
    this.press = null;
  }

  /** Rock it with a steady hand. */
  rock(presses = 8): void {
    this.cancelSeek();
    this.startHand(presses);
  }

  /** `more`: add to what the phone has felt already instead of starting over. */
  private startHand(presses: number, more = false): void {
    this.press = null;
    this.target = null;
    this.spin = 0;
    if (!more) {
      this.clearTrace();
      this.unsure = 0;
    }
    this.asked = true;
    this.hand = new Hand(this.rng, presses, this.rocker.s >= this.rocker.stops.s2 - 1e-9 ? -1 : 1, this.spec.mass);
    this.tell();
  }

  dragStart(): void {
    this.cancelSeek();
    this.asked = false;
    this.dragging = true;
    this.target = null;
    this.spin = 0;
    this.drift = { x: 0, y: 0 };
    this.hand = null;
  }
  dragTurn(delta: number, dt: number): void {
    if (dt > 0) this.spin = this.spin * 0.6 + (delta / dt) * 0.4;
    this.place({ ...this.pose, a: this.pose.a + delta });
  }
  dragSlide(dx: number, dy: number, dt: number): void {
    if (dt > 0) this.drift = { x: this.drift.x * 0.6 + (dx / dt) * 0.4, y: this.drift.y * 0.6 + (dy / dt) * 0.4 };
    this.place({ ...this.pose, x: this.pose.x + dx, y: this.pose.y + dy });
  }
  dragEnd(): void {
    this.dragging = false;
    if (this.reduced) {
      this.spin = 0;
      this.drift = { x: 0, y: 0 };
    }
    this.spin = Math.max(-5, Math.min(5, this.spin));
  }

  /** Glide to a pose. */
  goTo(p: Pose): void {
    this.spin = 0;
    this.drift = { x: 0, y: 0 };
    this.hand = null;
    if (this.reduced) {
      this.place(p);
      return;
    }
    this.target = p;
  }

  turnBy(rad: number): void {
    this.cancelSeek();
    const from = this.target ?? this.pose;
    this.goTo({ ...from, a: from.a + rad });
  }
  slideBy(dx: number, dy: number): void {
    this.cancelSeek();
    const from = this.target ?? this.pose;
    this.goTo({ ...from, x: clamp(from.x + dx), y: clamp(from.y + dy) });
  }

  goNearestStill(): boolean {
    const n = this.nearest();
    if (!n) return false;
    this.turnBy(n.turn);
    return true;
  }

  private place(p: Pose): void {
    if (this.shim) {
      this.shim = null;
      this.onShimLost?.();
    }
    this.pose = { x: clamp(p.x), y: clamp(p.y), a: p.a };
    this.clearTrace();
    this.restop();
  }

  setShim(s: Shim | null): void {
    this.cancelSeek();
    this.shim = s;
    this.clearTrace();
    this.restop();
    this.tell();
  }

  setFeet(mm: readonly number[] | null): void {
    this.cancelSeek();
    this.feet = mm;
    this.clearTrace();
    this.restop();
    this.tell();
  }

  /** The honest search: rock, read, turn, rock again. Uses only what the phone reads. */
  seek(): void {
    if (this.shim) {
      this.shim = null;
      this.restop();
    }
    this.seekTurns = 0;
    this.readings = [];
    this.advice = null;
    this.seekStage = 'rocking';
    this.startHand(6);
  }
  cancelSeek(): void {
    if (this.seekStage === 'rocking' || this.seekStage === 'turning') {
      this.hand = null;
      this.target = null;
    }
    this.seekStage = 'off';
  }
  forget(): void {
    this.readings = [];
    this.advice = null;
    this.clearTrace();
    this.tell();
  }

  // ---- the clock ------------------------------------------------------------

  /** Advance by dt seconds. Returns false when nothing is left to draw. */
  update(dtRaw: number): boolean {
    const dt = Math.min(dtRaw, 0.05) * this.rate;
    this.time += dt;
    const startAngle = this.pose.a;
    let moved = false;

    if (this.target) {
      const p = this.pose;
      const g = this.target;
      const k = 1 - Math.exp(-dt * 5.2);
      const left = Math.abs(g.a - p.a) + Math.hypot(g.x - p.x, g.y - p.y);
      const cap = (v: number, m: number): number => Math.max(-m, Math.min(m, v));
      if (left < 0.0006) {
        this.place(g);
        this.target = null;
      } else {
        this.place({ x: p.x + cap((g.x - p.x) * k, 0.9 * dt), y: p.y + cap((g.y - p.y) * k, 0.9 * dt), a: p.a + cap((g.a - p.a) * k, 1.5 * dt) });
      }
      moved = true;
    } else if (!this.dragging && (Math.abs(this.spin) > 0.004 || Math.hypot(this.drift.x, this.drift.y) > 0.002)) {
      const slow = Math.exp(-dt * 3.4);
      this.spin *= slow;
      this.spin -= Math.sign(this.spin) * Math.min(Math.abs(this.spin), 0.5 * dt);
      this.drift = { x: this.drift.x * slow * 0.96, y: this.drift.y * slow * 0.96 };
      this.place({ x: this.pose.x + this.drift.x * dt, y: this.pose.y + this.drift.y * dt, a: this.pose.a + this.spin * dt });
      moved = true;
      // A slow table falls into a still spot the way a drawer closes the last centimetre.
      if (Math.abs(this.spin) < 0.35 && Math.hypot(this.drift.x, this.drift.y) < 0.01) {
        const n = this.nearest();
        if (n && Math.abs(n.turn) < 0.05) {
          this.goTo({ ...this.pose, a: this.pose.a + n.turn });
        }
      }
    }

    // Small fixed steps, so a slow screen gives the same rocking and the same reading as a fast one.
    let swinging = false;
    const n = Math.max(1, Math.round(dt * 240));
    const d = dt / n;
    const live = !moved && !this.dragging;
    const spinNow = dt > 0 ? (this.pose.a - startAngle) / dt : 0;
    for (let i = 0; i < n; i++) {
      let torque = 0;
      if (this.press) torque += this.rocker.torqueAt(this.press.force, this.press.dx, this.press.dy);
      if (this.hand) {
        torque += this.hand.step(d) * this.rocker.stops.arm * 1.05;
        if (this.hand.done) this.hand = null;
      }
      if (this.drive) {
        this.turnOfDrum += 2 * Math.PI * this.drive.hz * d;
        // The off-centre load pulls outward with m r ω², at about half the machine's height.
        torque += this.drive.load * (2 * Math.PI * this.drive.hz) ** 2 * Math.cos(this.turnOfDrum) * this.spec.height * 0.5;
      }
      const before = this.rocker.s;
      this.rocker.step(d, torque, (k) => {
        this.knocks++;
        this.onKnock?.(k);
      });
      if (Math.abs(this.rocker.s - before) > 1e-9) swinging = true;
      const lean = this.rocker.v * this.spec.height * (this.reduced ? 0 : 1);
      this.glass.step(d, lean * this.rocker.stops.nx + this.drift.x * 0.4, lean * this.rocker.stops.ny + this.drift.y * 0.4);
      this.nextSample -= d;
      if (this.nextSample <= 0) {
        this.nextSample += 1 / 60;
        const om = this.rocker.omega();
        const sample = this.sensor.read(this.time - dt + (i + 1) * d, this.pose.a, { x: om.x, y: om.y, z: spinNow }, topSlope(this.rocker));
        if (live) this.samples.push(sample);
        this.onSample?.(sample);
      }
    }
    if (this.samples.length > 900) this.samples.splice(0, this.samples.length - 900);

    const busy = moved || swinging || this.dragging || !!this.hand || !!this.press || !!this.drive;
    this.calmFor = busy ? 0 : this.calmFor + dt;

    this.nextEstimate -= dt;
    if (!moved && !this.dragging && this.nextEstimate <= 0 && this.samples.length > 30 && this.calmFor < 1.4) {
      this.nextEstimate = 0.2;
      this.estimate = estimateGyro(this.samples, this.spec, 2.6);
    }
    if (this.calmFor > 0.35 && this.calmFor - dt <= 0.35) this.settle();

    const still = this.isStill && !moved && !this.dragging && !this.target;
    if (still && !this.wasStill) this.onStill?.();
    if (!moved && !this.dragging) this.wasStill = still;

    this.nextTell -= dt;
    if (this.nextTell <= 0 && (busy || this.calmFor < 0.6)) {
      this.nextTell = 0.09;
      this.tell();
    }
    return busy || !this.glass.calm || this.calmFor < 1.6 || this.seekStage === 'rocking' || this.seekStage === 'turning';
  }

  /** Everything has just come to rest. Take the reading and decide what is next. */
  private settle(): void {
    if (this.samples.length > 30) this.estimate = estimateGyro(this.samples, this.spec, 2.6);
    const e = this.estimate;
    if (e.state === 'reading') this.keep(e.reading.w, e.reading.se);
    else if (e.state === 'still' && this.asked) this.keep(0, 0.12);
    this.asked = false;

    if (this.seekStage === 'rocking') {
      if (e.state === 'still') {
        this.seekStage = 'done';
      } else if (e.state === 'waiting' && ++this.unsure < 3) {
        this.startHand(6, true);
      } else if (e.state === 'waiting') {
        // Three goes and still no clear swing: the gap is at the edge of what a phone can feel.
        const felt = Math.max(0, ...e.swings.map((s) => (Math.abs(s.deg) * Math.PI) / 180)) * rockArm(this.spec) * 1000;
        this.keep(0, 0.2);
        this.seekStage = felt < 0.6 ? 'done' : 'stuck';
      } else if (this.seekTurns >= 5 || !this.advice) {
        this.seekStage = 'stuck';
      } else {
        this.seekTurns++;
        this.seekStage = 'turning';
        this.goTo({ ...this.pose, a: this.pose.a + this.advice.turn });
      }
    } else if (this.seekStage === 'turning' && !this.target) {
      this.seekStage = 'rocking';
      this.startHand(6);
    }
    this.tell();
  }

  private keep(w: number, se: number): void {
    const same = (r: SimReading): boolean => Math.abs(r.pose.a - this.pose.a) < 0.004 && Math.hypot(r.pose.x - this.pose.x, r.pose.y - this.pose.y) < 0.002;
    if (this.shim) return;
    this.readings = [...this.readings.filter((r) => !same(r)), { pose: this.pose, w, se }].slice(-14);
    this.advice = Math.abs(w) < STILL_MM ? null : nextTurn(this.spec, this.pose, this.observations());
  }

  observations(): Observation[] {
    return this.readings.map((r) => observe(this.spec, r.pose, r.w, r.se));
  }

  /** The true nearest still spot. Used by the picture, never by the search. */
  nearest(): { turn: number } | null {
    const key = `${this.pose.x.toFixed(4)},${this.pose.y.toFixed(4)},${this.pose.a.toFixed(4)},${this.floor.kind}${this.floor.seed}.${this.floor.version}${this.spec.id}`;
    if (key !== this.nearFor) {
      this.nearFor = key;
      const n = nearestStill(this.h, this.spec, this.pose);
      this.near = n ? { turn: n.a - this.pose.a } : null;
    }
    return this.near;
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  read(): Telemetry {
    this.snapshot ??= this.build();
    return this.snapshot;
  }

  private build(): Telemetry {
    const moving = !!this.target || this.dragging || Math.abs(this.spin) > 0.004;
    const l = this.rocker.lifted;
    return {
      kind: this.spec.id,
      floor: this.floor.kind,
      seed: this.floor.seed,
      pose: this.pose,
      w: this.w,
      gap: this.gap,
      still: this.isStill,
      lifted: l === null ? null : FOOT_IDS[l],
      moving,
      handOn: !!this.hand,
      phone: this.estimate,
      readings: this.readings,
      advice: this.advice,
      nearest: this.nearest(),
      seek: this.seekStage,
      seekTurns: this.seekTurns,
      shim: this.shim,
      spilled: this.glass.spilled > 0,
      knocks: this.knocks,
    };
  }

  tell(): void {
    this.snapshot = this.build();
    const s = this.snapshot;
    this.listeners.forEach((f) => f(s));
  }
}

const clamp = (v: number): number => Math.max(-SLIDE_LIMIT, Math.min(SLIDE_LIMIT, v));
