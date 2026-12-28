/**
 * Four-footed things. Lengths in metres, mass in kilograms.
 *
 * Feet are named as you see them from above when you stand at the near edge:
 *
 *     A ───── B     far side
 *     │       │
 *     D ───── C     near side
 *
 * A–C is one diagonal, B–D is the other.
 */
export type FootId = 'A' | 'B' | 'C' | 'D';
export const FOOT_IDS: readonly FootId[] = ['A', 'B', 'C', 'D'];

export type TableKind = 'cafe' | 'bistro' | 'dining' | 'workbench' | 'washer';

export interface TableSpec {
  readonly id: TableKind;
  readonly name: string;
  readonly footW: number;
  readonly footD: number;
  readonly topW: number;
  readonly topD: number;
  readonly round: boolean;
  readonly height: number;
  readonly mass: number;
  /** Height of the centre of mass above the feet. */
  readonly com: number;
}

export interface Pose {
  readonly x: number;
  readonly y: number;
  /** Turn seen from above, radians, anticlockwise positive. */
  readonly a: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export const TABLES: Record<TableKind, TableSpec> = {
  cafe: { id: 'cafe', name: 'Café table', footW: 0.6, footD: 0.6, topW: 0.7, topD: 0.7, round: false, height: 0.74, mass: 14, com: 0.56 },
  bistro: { id: 'bistro', name: 'Round bistro table', footW: 0.42, footD: 0.42, topW: 0.7, topD: 0.7, round: true, height: 0.74, mass: 17, com: 0.44 },
  dining: { id: 'dining', name: 'Dining table', footW: 1.2, footD: 0.66, topW: 1.4, topD: 0.8, round: false, height: 0.75, mass: 36, com: 0.62 },
  workbench: { id: 'workbench', name: 'Workbench', footW: 1.1, footD: 0.55, topW: 1.2, topD: 0.6, round: false, height: 0.86, mass: 48, com: 0.6 },
  washer: { id: 'washer', name: 'Washing machine', footW: 0.52, footD: 0.46, topW: 0.6, topD: 0.58, round: false, height: 0.85, mass: 68, com: 0.42 },
};

export const TABLE_LIST: readonly TableSpec[] = Object.values(TABLES);

export const isSquare = (s: TableSpec): boolean => Math.abs(s.footW - s.footD) < 1e-6;

/** Foot positions in the table's own frame, order A B C D. */
export function localFeet(s: Pick<TableSpec, 'footW' | 'footD'>): [Vec2, Vec2, Vec2, Vec2] {
  const w = s.footW / 2;
  const d = s.footD / 2;
  return [
    { x: -w, y: d },
    { x: w, y: d },
    { x: w, y: -d },
    { x: -w, y: -d },
  ];
}

/** Foot positions on the floor, order A B C D. */
export function worldFeet(s: Pick<TableSpec, 'footW' | 'footD'>, p: Pose): [Vec2, Vec2, Vec2, Vec2] {
  const c = Math.cos(p.a);
  const n = Math.sin(p.a);
  const put = (v: Vec2): Vec2 => ({ x: p.x + v.x * c - v.y * n, y: p.y + v.x * n + v.y * c });
  const f = localFeet(s);
  return [put(f[0]), put(f[1]), put(f[2]), put(f[3])];
}

/** Distance from a foot to the diagonal it does not sit on. This is the lever that turns an angle into a gap. */
export function rockArm(s: Pick<TableSpec, 'footW' | 'footD'>): number {
  return (s.footW * s.footD) / Math.hypot(s.footW, s.footD);
}

/** The turn inside which a still spot must exist: a quarter for squares, a half for other rectangles. */
export function searchSpan(s: TableSpec): number {
  return isSquare(s) ? Math.PI / 2 : Math.PI;
}
