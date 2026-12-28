import type { Rng } from './rng';
import { Rocker, stopsFor, type Knock } from './rocking';
import type { HeightFn } from './wobble';
import type { Pose, TableSpec } from './table';

/** One reading, in the units and axes a browser reports: degrees per second, metres per second squared, degrees. */
export interface MotionSample {
  /** Seconds. */
  t: number;
  /** Rotation rate about the phone's own x (right), y (up the screen) and z (out of the screen). */
  rx: number;
  ry: number;
  rz: number;
  /** Acceleration including gravity. */
  ax: number;
  ay: number;
  az: number;
}

export interface PhoneModel {
  rate: number;
  /** Gyro noise per sample, deg/s. */
  gyroNoise: number;
  /** Gyro offset left after the phone's own calibration, deg/s (one sigma). */
  gyroBias: number;
  /** Gyro scale error (one sigma, as a fraction). */
  gyroScale: number;
  accNoise: number;
  accBias: number;
  /** Rounding that browsers apply on purpose. Zero switches it off. */
  roundRate: number;
  roundAcc: number;
  /** Jitter of the sample clock, seconds. */
  jitter: number;
}

/**
 * Defaults: a mid-range phone read through a browser. The 0.1 steps are the
 * precision limits in the W3C Device Orientation and Motion specification.
 */
export const BROWSER_PHONE: PhoneModel = {
  rate: 60,
  gyroNoise: 0.05,
  gyroBias: 0.06,
  gyroScale: 0.01,
  accNoise: 0.022,
  accBias: 0.06,
  roundRate: 0.1,
  roundAcc: 0.1,
  jitter: 0.001,
};

const DEG = 180 / Math.PI;
const G = 9.81;
const quantise = (v: number, q: number): number => (q > 0 ? Math.round(v / q) * q : v);

/** Turns the true motion of the table into what a web page would be told. */
export class PhoneSensor {
  private readonly bias: [number, number, number];
  private readonly scale: [number, number, number];
  private readonly accBias: [number, number, number];

  constructor(
    readonly model: PhoneModel,
    private readonly rng: Rng,
    /** How far the phone is turned from square with the table, radians. */
    readonly yaw = 0,
  ) {
    const m = model;
    this.bias = [rng.gauss() * m.gyroBias, rng.gauss() * m.gyroBias, rng.gauss() * m.gyroBias];
    this.scale = [1 + rng.gauss() * m.gyroScale, 1 + rng.gauss() * m.gyroScale, 1 + rng.gauss() * m.gyroScale];
    this.accBias = [rng.gauss() * m.accBias, rng.gauss() * m.accBias, rng.gauss() * m.accBias];
  }

  /**
   * @param tableAngle turn of the table in the floor frame
   * @param om angular velocity in the floor frame, rad/s
   * @param slope surface slope in the floor frame, rise per unit length
   */
  read(t: number, tableAngle: number, om: { x: number; y: number; z?: number }, slope: { x: number; y: number }): MotionSample {
    const m = this.model;
    const g = this.rng;
    const a = tableAngle + this.yaw;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const wx = (om.x * c + om.y * s) * DEG;
    const wy = (-om.x * s + om.y * c) * DEG;
    const sx = slope.x * c + slope.y * s;
    const sy = -slope.x * s + slope.y * c;
    const rate = (v: number, i: number): number => quantise(v * this.scale[i] + this.bias[i] + g.gauss() * m.gyroNoise, m.roundRate);
    const acc = (v: number, i: number): number => quantise(v + this.accBias[i] + g.gauss() * m.accNoise, m.roundAcc);
    return {
      t,
      rx: rate(wx, 0),
      ry: rate(wy, 1),
      rz: rate((om.z ?? 0) * DEG, 2),
      ax: acc(G * sx, 0),
      ay: acc(G * sy, 1),
      az: acc(G * (1 - (sx * sx + sy * sy) / 2), 2),
    };
  }
}

/** Slope of the table top in the floor frame, from the state of a rocker. */
export function topSlope(r: Rocker): { x: number; y: number } {
  const k = r.stops;
  return { x: (k.t / 1000) * k.ux + r.s * k.nx, y: (k.t / 1000) * k.uy + r.s * k.ny };
}

/** A hand that presses one loose corner, waits for the knock, then presses the other. */
export class Hand {
  private phase = 0;
  private side: 1 | -1;
  private readonly force: number[];
  private readonly beat: number;
  presses = 0;

  constructor(
    rng: Rng,
    readonly total: number,
    start: 1 | -1 = 1,
    /** Heavier things get a firmer push. */
    mass = 14,
  ) {
    this.side = start;
    this.beat = rng.range(0.5, 0.64);
    this.force = Array.from({ length: total }, () => rng.range(24, 40) * Math.pow(mass / 14, 0.8));
  }

  get done(): boolean {
    return this.presses >= this.total;
  }

  /** Signed force in newtons on the corner over the second (+) or first (−) loose foot. */
  step(dt: number): number {
    if (this.done) return 0;
    this.phase += dt;
    const press = 0.34;
    let f = 0;
    if (this.phase < press) f = this.force[this.presses] * Math.sin((Math.PI * this.phase) / press) * this.side;
    if (this.phase >= this.beat) {
      this.phase -= this.beat;
      this.presses += 1;
      this.side = this.side === 1 ? -1 : 1;
    }
    return f;
  }
}

export interface VirtualRun {
  samples: MotionSample[];
  knocks: (Knock & { t: number })[];
  /** Index of the foot in the air at the end, or null if the table is between its stops. */
  lifted: number | null;
}

/** Rock a table and record it, as fast as the computer can. */
export function recordRocking(h: HeightFn, spec: TableSpec, pose: Pose, sensor: PhoneSensor, rng: Rng, presses = 8): VirtualRun {
  const rocker = new Rocker(spec, stopsFor(h, spec, pose));
  const hand = new Hand(rng, presses, rocker.s >= rocker.stops.s2 - 1e-9 ? -1 : 1, spec.mass);
  const samples: MotionSample[] = [];
  const knocks: (Knock & { t: number })[] = [];
  const dt = 1 / sensor.model.rate;
  const lead = 0.45;
  const lever = rocker.stops.arm * 1.05;
  const sub = 1 / 480;
  let clock = 0;
  let next = 0;
  const end = lead + presses * 0.66 + 0.5;
  while (clock < end) {
    const f = clock < lead ? 0 : hand.step(sub);
    rocker.step(sub, f * lever, (k) => knocks.push({ ...k, t: clock }));
    clock += sub;
    if (clock >= next) {
      const stamp = clock + rng.gauss() * sensor.model.jitter;
      samples.push(sensor.read(stamp, pose.a, rocker.omega(), topSlope(rocker)));
      next += dt;
    }
  }
  return { samples, knocks, lifted: rocker.resting ? rocker.lifted : null };
}
