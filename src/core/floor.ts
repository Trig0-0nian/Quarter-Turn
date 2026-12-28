import { createRng, hashSeed } from './rng';

export type FloorKind = 'terrace' | 'slab' | 'boards' | 'cellar' | 'lawn' | 'tiles';

export interface FloorPreset {
  readonly kind: FloorKind;
  readonly name: string;
  readonly note: string;
}

export const FLOORS: readonly FloorPreset[] = [
  { kind: 'terrace', name: 'Street terrace', note: 'Slopes to the gutter, dips where cars once parked' },
  { kind: 'slab', name: 'Poured slab', note: 'Looks flat. It is not' },
  { kind: 'boards', name: 'Old floorboards', note: 'Every board has cupped a little' },
  { kind: 'cellar', name: 'Cellar with a drain', note: 'One big bowl. Bowls do not make tables rock' },
  { kind: 'lawn', name: 'Garden lawn', note: 'Lumpy, with gaps you can see' },
  { kind: 'tiles', name: 'Loose tiles', note: 'Real steps between tiles, so turning may fail' },
];

export const floorName = (k: FloorKind): string => FLOORS.find((f) => f.kind === k)?.name ?? k;

interface Wave {
  kx: number;
  ky: number;
  amp: number;
  phase: number;
}

const smooth = (t: number): number => {
  const u = t < 0 ? 0 : t > 1 ? 1 : t;
  return u * u * (3 - 2 * u);
};

/** A floor is a height in millimetres for every point in metres. */
export class Floor {
  readonly kind: FloorKind;
  readonly seed: number;
  /** Goes up when the shape changes. Only floors made by hand ever do. */
  version = 0;
  private readonly waves: Wave[] = [];
  private slopeX = 0;
  private slopeY = 0;
  private bowl = 0;

  constructor(kind: FloorKind, seed: number) {
    this.kind = kind;
    this.seed = seed;
    const r = createRng(hashSeed('floor', kind, seed));
    const spec = {
      terrace: { rms: 4.2, lo: 1.0, hi: 4.5, slope: 9, n: 22 },
      slab: { rms: 2.4, lo: 0.9, hi: 4.0, slope: 1.5, n: 20 },
      boards: { rms: 2.2, lo: 1.2, hi: 4.2, slope: 2, n: 14 },
      cellar: { rms: 1.5, lo: 1.1, hi: 3.6, slope: 0, n: 16 },
      lawn: { rms: 6.5, lo: 0.8, hi: 3.4, slope: 6, n: 26 },
      tiles: { rms: 1.5, lo: 1.4, hi: 4.4, slope: 1, n: 12 },
    }[kind];
    let power = 0;
    for (let i = 0; i < spec.n; i++) {
      const lambda = spec.lo * Math.pow(spec.hi / spec.lo, r.next());
      const dir = r.range(0, Math.PI * 2);
      const k = (2 * Math.PI) / lambda;
      const amp = Math.pow(lambda, 1.25) * (0.5 + r.next());
      power += (amp * amp) / 2;
      this.waves.push({ kx: Math.cos(dir) * k, ky: Math.sin(dir) * k, amp, phase: r.range(0, Math.PI * 2) });
    }
    const scale = spec.rms / Math.sqrt(power);
    for (const w of this.waves) w.amp *= scale;
    const sd = r.range(0, Math.PI * 2);
    this.slopeX = Math.cos(sd) * spec.slope;
    this.slopeY = Math.sin(sd) * spec.slope;
    if (kind === 'cellar') this.bowl = 7;
  }

  private cell(i: number, j: number, tag: string): [number, number, number] {
    const key = hashSeed(tag, this.seed, i, j);
    const r = createRng(key);
    return [r.gauss(), r.gauss(), r.gauss()];
  }

  private cells = new Map<string, [number, number, number]>();
  private cached(i: number, j: number, tag: string): [number, number, number] {
    const key = `${tag}${i},${j}`;
    let v = this.cells.get(key);
    if (!v) {
      v = this.cell(i, j, tag);
      this.cells.set(key, v);
    }
    return v;
  }

  /** Height in millimetres at (x, y) metres. */
  h(x: number, y: number): number {
    let z = this.slopeX * x + this.slopeY * y;
    for (const w of this.waves) z += w.amp * Math.sin(w.kx * x + w.ky * y + w.phase);
    if (this.bowl) z += this.bowl * (x * x + y * y);
    if (this.kind === 'boards') z += this.board(x);
    if (this.kind === 'tiles') z += this.tile(x, y);
    return z;
  }

  private board(x: number): number {
    const width = 0.145;
    const joint = 0.012;
    const u = x / width;
    const i = Math.floor(u);
    const f = u - i;
    const at = (n: number, local: number): number => {
      const c = this.cached(n, 0, 'b');
      const v = local * 2 - 1;
      return 0.55 * c[0] + (0.75 + 0.3 * c[1]) * (v * v - 0.33) + 0.25 * c[2] * v;
    };
    const here = at(i, f);
    const j = joint / width;
    if (f < j / 2) {
      const t = smooth(0.5 + f / j);
      return here * t + at(i - 1, 1) * (1 - t);
    }
    if (f > 1 - j / 2) {
      const t = smooth(0.5 + (1 - f) / j);
      return here * t + at(i + 1, 0) * (1 - t);
    }
    return here;
  }

  private tile(x: number, y: number): number {
    const size = 0.45;
    const joint = 0.004;
    const one = (i: number, j: number): number => {
      const c = this.cached(i, j, 't');
      return 0.95 * c[0] + 1.5 * c[1] * (x / size - i - 0.5) + 1.5 * c[2] * (y / size - j - 0.5);
    };
    const u = x / size;
    const v = y / size;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fu = u - i;
    const fv = v - j;
    const e = joint / size / 2;
    const di = fu < e ? -1 : fu > 1 - e ? 1 : 0;
    const dj = fv < e ? -1 : fv > 1 - e ? 1 : 0;
    const wu = di === 0 ? 1 : smooth(0.5 + (di < 0 ? fu : 1 - fu) / (2 * e));
    const wv = dj === 0 ? 1 : smooth(0.5 + (dj < 0 ? fv : 1 - fv) / (2 * e));
    let z = one(i, j) * wu * wv;
    if (di) z += one(i + di, j) * (1 - wu) * wv;
    if (dj) z += one(i, j + dj) * wu * (1 - wv);
    if (di && dj) z += one(i + di, j + dj) * (1 - wu) * (1 - wv);
    return z;
  }
}
