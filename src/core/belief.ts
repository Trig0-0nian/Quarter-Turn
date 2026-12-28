import type { Pose, TableSpec, Vec2 } from './table';
import { worldFeet } from './table';

/**
 * What the readings say about the floor.
 *
 * The floor height is treated as a smooth random surface (a Gaussian process).
 * A rocking table never reports a height. It reports hA − hB + hC − hD, which is
 * still a linear function of the surface, so every reading updates the whole
 * floor exactly, without approximation.
 */
export interface Observation {
  feet: readonly [Vec2, Vec2, Vec2, Vec2];
  w: number;
  se: number;
}

const SIGN = [1, -1, 1, -1] as const;

export interface FloorPrior {
  /** Amplitude (mm) and length scale (m) of each layer of roughness. */
  layers: readonly { amp: number; len: number }[];
  /** Error a reading always has, mm: foot size, a hand on the table, a rug. */
  nugget: number;
}

export const DEFAULT_PRIOR: FloorPrior = {
  layers: [
    { amp: 4.6, len: 0.95 },
    { amp: 1.0, len: 0.38 },
  ],
  nugget: 0.1,
};

export class FloorBelief {
  private L: Float64Array = new Float64Array(0);
  private alpha: Float64Array = new Float64Array(0);
  private n = 0;
  /** How rough this floor looks compared with the starting guess. Learned from the readings. */
  roughness = 1;

  constructor(
    readonly observations: readonly Observation[],
    readonly prior: FloorPrior = DEFAULT_PRIOR,
  ) {
    // Empirical Bayes: scale the prior until the readings look typical of it.
    for (let pass = 0; pass < 3; pass++) {
      this.fit();
      if (!this.n) break;
      const fitScore = this.quadratic();
      const weight = 1.5;
      const next = this.roughness * Math.sqrt((weight + fitScore) / (weight + this.n));
      const settled = Math.abs(next / this.roughness - 1) < 0.03;
      this.roughness = Math.min(4, Math.max(0.25, next));
      if (settled) break;
    }
    if (this.n) this.fit();
  }

  /** yᵀK⁻¹y. Equal to the number of readings when the prior fits. */
  private quadratic(): number {
    let q = 0;
    for (let i = 0; i < this.n; i++) q += this.observations[i].w * this.alpha[i];
    return q;
  }

  private k(ax: number, ay: number, bx: number, by: number): number {
    const d2 = (ax - bx) * (ax - bx) + (ay - by) * (ay - by);
    let v = 0;
    for (const l of this.prior.layers) v += l.amp * l.amp * Math.exp(-d2 / (2 * l.len * l.len));
    return v * this.roughness * this.roughness;
  }

  private cross(p: readonly Vec2[], q: readonly Vec2[]): number {
    let v = 0;
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) v += SIGN[a] * SIGN[b] * this.k(p[a].x, p[a].y, q[b].x, q[b].y);
    return v;
  }

  private fit(): void {
    const obs = this.observations;
    const n = obs.length;
    this.n = n;
    const L = new Float64Array(n * n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= i; j++) {
        let v = this.cross(obs[i].feet, obs[j].feet);
        if (i === j) v += obs[i].se * obs[i].se + this.prior.nugget * this.prior.nugget;
        for (let m = 0; m < j; m++) v -= L[i * n + m] * L[j * n + m];
        L[i * n + j] = i === j ? Math.sqrt(Math.max(v, 1e-9)) : v / L[j * n + j];
      }
    }
    const y = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let v = obs[i].w;
      for (let m = 0; m < i; m++) v -= L[i * n + m] * y[m];
      y[i] = v / L[i * n + i];
    }
    const a = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let v = y[i];
      for (let m = i + 1; m < n; m++) v -= L[m * n + i] * a[m];
      a[i] = v / L[i * n + i];
    }
    this.L = L;
    this.alpha = a;
  }

  /** Expected wobble at a pose and how unsure we are, both in millimetres. */
  predict(spec: Pick<TableSpec, 'footW' | 'footD'>, pose: Pose): { mean: number; sd: number } {
    const feet = worldFeet(spec, pose);
    const n = this.n;
    let varr = this.cross(feet, feet);
    if (!n) return { mean: 0, sd: Math.sqrt(varr) };
    const ks = new Float64Array(n);
    let mean = 0;
    for (let i = 0; i < n; i++) {
      ks[i] = this.cross(feet, this.observations[i].feet);
      mean += ks[i] * this.alpha[i];
    }
    for (let i = 0; i < n; i++) {
      let v = ks[i];
      for (let m = 0; m < i; m++) v -= this.L[i * n + m] * ks[m];
      v /= this.L[i * n + i];
      ks[i] = v;
      varr -= v * v;
    }
    return { mean, sd: Math.sqrt(Math.max(1e-6, varr)) };
  }

  /** The most likely floor. Any slope or offset is invisible to a table, so only its shape means anything. */
  height(x: number, y: number): number {
    let z = 0;
    for (let i = 0; i < this.n; i++) {
      const f = this.observations[i].feet;
      let v = 0;
      for (let b = 0; b < 4; b++) v += SIGN[b] * this.k(x, y, f[b].x, f[b].y);
      z += v * this.alpha[i];
    }
    return z;
  }
}

/** Mean of |X| for a normal X. */
export function expectedAbs(mean: number, sd: number): number {
  if (sd < 1e-6) return Math.abs(mean);
  const z = mean / sd;
  return sd * Math.sqrt(2 / Math.PI) * Math.exp((-z * z) / 2) + mean * (1 - 2 * phi(-z));
}

/** Chance that |X| < limit for a normal X. */
export function chanceWithin(limit: number, mean: number, sd: number): number {
  return phi((limit - mean) / sd) - phi((-limit - mean) / sd);
}

/** Standard normal distribution function. */
export function phi(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}
