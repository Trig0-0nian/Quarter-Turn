/**
 * Water in a glass, first sideways mode only.
 *
 *   ω² = g k tanh(k h),  k = 1.8412 / R
 *
 * For a drinking glass this is close to 4 swings a second, which is why a
 * rocking table is so good at spilling it.
 */
export class Glass {
  readonly omega: number;
  /** Surface slope in x and y. */
  sx = 0;
  sy = 0;
  private vx = 0;
  private vy = 0;
  private lx = 0;
  private ly = 0;
  spilled = 0;

  constructor(
    readonly radius = 0.033,
    readonly depth = 0.085,
    readonly freeboard = 0.012,
  ) {
    const k = 1.8412 / radius;
    this.omega = Math.sqrt(9.81 * k * Math.tanh(k * depth));
  }

  /** Feed the sideways velocity of the glass, m/s. Returns true at the moment water goes over the rim. */
  step(dt: number, velX: number, velY: number): boolean {
    const n = Math.max(1, Math.ceil(dt / 0.002));
    const d = dt / n;
    const ax = (velX - this.lx) / Math.max(dt, 1e-4);
    const ay = (velY - this.ly) / Math.max(dt, 1e-4);
    this.lx = velX;
    this.ly = velY;
    const w2 = this.omega * this.omega;
    const zeta = 0.022;
    for (let i = 0; i < n; i++) {
      this.vx += (-w2 * (this.sx + (0.84 * ax) / 9.81) - 2 * zeta * this.omega * this.vx) * d;
      this.vy += (-w2 * (this.sy + (0.84 * ay) / 9.81) - 2 * zeta * this.omega * this.vy) * d;
      this.sx += this.vx * d;
      this.sy += this.vy * d;
    }
    const height = Math.hypot(this.sx, this.sy) * this.radius;
    if (height > this.freeboard - this.spilled) {
      this.spilled = Math.min(this.freeboard * 0.55, this.spilled + (height - (this.freeboard - this.spilled)) * 0.5);
      this.vx *= 0.7;
      this.vy *= 0.7;
      return true;
    }
    return false;
  }

  get calm(): boolean {
    return Math.abs(this.sx) + Math.abs(this.sy) + (Math.abs(this.vx) + Math.abs(this.vy)) / this.omega < 0.002;
  }

  refill(): void {
    this.spilled = 0;
  }
  /** Flat water, at once. */
  settle(): void {
    this.sx = this.sy = this.vx = this.vy = this.lx = this.ly = 0;
  }
}

/** What stands on the table. Each vessel has its own swing rate, from its width and depth alone. */
export type Drink = 'water' | 'tea' | 'soup';
export const VESSELS: Record<Drink, { name: string; holds: string; radius: number; depth: number; freeboard: number }> = {
  water: { name: 'Water', holds: 'glass', radius: 0.033, depth: 0.085, freeboard: 0.012 },
  tea: { name: 'Tea', holds: 'cup', radius: 0.038, depth: 0.05, freeboard: 0.009 },
  soup: { name: 'Soup', holds: 'bowl', radius: 0.07, depth: 0.03, freeboard: 0.011 },
};
export const DRINKS = Object.keys(VESSELS) as Drink[];
export function glassFor(d: Drink): Glass {
  const v = VESSELS[d];
  return new Glass(v.radius, v.depth, v.freeboard);
}
/** Swings a second. */
export const swingRate = (d: Drink): number => glassFor(d).omega / (2 * Math.PI);
