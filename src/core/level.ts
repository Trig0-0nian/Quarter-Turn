import { localFeet, type TableSpec, type FootId, FOOT_IDS } from './table';

/** Rise in millimetres for each metre to the right and each metre away from you. */
export interface Slope {
  readonly x: number;
  readonly y: number;
}

const DEG = Math.PI / 180;

/**
 * What a browser's beta and gamma say about the surface the phone lies on.
 *
 * The angles are turns about the phone's own axes, z then x then y, so the
 * heights of its right edge and its top edge are −cos β sin γ and sin β.
 */
export function slopeOf(betaDeg: number, gammaDeg: number): Slope {
  const right = -Math.cos(betaDeg * DEG) * Math.sin(gammaDeg * DEG);
  const top = Math.sin(betaDeg * DEG);
  return { x: (1000 * right) / Math.sqrt(1 - right * right), y: (1000 * top) / Math.sqrt(1 - top * top) };
}

export interface Levelled {
  slope: Slope;
  /** What the phone itself reads on a perfectly level table. Its camera bump, mostly. */
  own: Slope;
}

/**
 * Turn the phone end for end and read again. The table's slope changes sign as
 * the phone sees it, the phone's own error does not.
 *
 *   first = slope + own,   second = −slope + own
 */
export const reversal = (first: Slope, second: Slope): Levelled => ({
  slope: { x: (first.x - second.x) / 2, y: (first.y - second.y) / 2 },
  own: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
});

export interface Lifts {
  /** Extra height for legs A, B, C, D in millimetres. The highest leg gets none. */
  mm: [number, number, number, number];
  lowest: FootId;
  highest: FootId;
  /** Height difference between the lowest and the highest foot. */
  range: number;
}

/**
 * Heights to add under each foot so that the top is level and nothing rocks.
 *
 * @param slope slope of the top while it rests on three feet
 * @param open the foot that hangs in the air in that position, and by how much
 */
export function liftsFor(spec: Pick<TableSpec, 'footW' | 'footD'>, slope: Slope, open?: { foot: FootId; mm: number } | null): Lifts {
  const floor = localFeet(spec).map((f, i) => f.x * slope.x + f.y * slope.y - (open && FOOT_IDS[i] === open.foot ? open.mm : 0));
  const top = Math.max(...floor);
  const low = Math.min(...floor);
  const mm = floor.map((z) => top - z) as [number, number, number, number];
  return { mm, lowest: FOOT_IDS[floor.indexOf(low)], highest: FOOT_IDS[floor.indexOf(top)], range: top - low };
}

/** Collects angles while the phone lies still, and says when they have settled. */
export class Settle {
  private list: { t: number; x: number; y: number }[] = [];
  constructor(
    readonly seconds = 1.6,
    /** Largest wander that still counts as lying still, mm per metre. */
    readonly calm = 6,
  ) {}
  clear(): void {
    this.list = [];
  }
  /** 0 to 1: how much of the quiet spell has passed. */
  progress = 0;
  feed(t: number, s: Slope): Slope | null {
    this.list.push({ t, x: s.x, y: s.y });
    while (this.list.length && t - this.list[0].t > this.seconds) this.list.shift();
    const xs = this.list.map((q) => q.x);
    const ys = this.list.map((q) => q.y);
    const wander = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    if (wander > this.calm) {
      this.list = this.list.slice(-1);
      this.progress = 0;
      return null;
    }
    const span = t - this.list[0].t;
    this.progress = Math.min(1, span / (this.seconds * 0.94));
    if (this.progress < 1 || this.list.length < 10) return null;
    const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
    return { x: mean(xs), y: mean(ys) };
  }
}
