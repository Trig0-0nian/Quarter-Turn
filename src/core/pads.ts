/** Foot pads for a 3D printer: a disc as thick as the gap, with a rim so the foot cannot walk off it. All millimetres. */

export interface PadSpec {
  /** Gap to fill. */
  gap: number;
  /** Diameter of the table's foot. */
  foot: number;
  /** Table number and leg, raised on the tab. */
  mark: string;
}

export const LAYER = 0.2;
/** Below this a pad is too thin to print, and paper is the better answer. */
export const THINNEST = 0.4;
const RIM = 2.2;
const WALL = 3.2;
const SLACK = 0.6;
const DIGIT_W = 5;
const DIGIT_H = 9;
const STROKE = 1.2;

export const printedThickness = (gap: number): number => Math.max(THINNEST, Math.round(gap / LAYER) * LAYER);

type P3 = readonly [number, number, number];
/** One closed skin. A pad is a few of them, overlapping, which every slicer joins. */
export type Shell = [P3, P3, P3][];

const SIDES = 72;

/** Spin a closed outline of [radius, height] points about the vertical axis. The outline runs anticlockwise. */
function lathe(outline: readonly (readonly [number, number])[]): Shell {
  const out: Shell = [];
  const at = (r: number, z: number, i: number): P3 => {
    const a = ((i % SIDES) / SIDES) * Math.PI * 2;
    return [r * Math.cos(a), r * Math.sin(a), z];
  };
  for (let k = 0; k < outline.length; k++) {
    const [r0, z0] = outline[k];
    const [r1, z1] = outline[(k + 1) % outline.length];
    if (r0 === 0 && r1 === 0) continue;
    for (let i = 0; i < SIDES; i++) {
      const a = at(r0, z0, i);
      const b = at(r1, z1, i);
      const c = at(r1, z1, i + 1);
      const d = at(r0, z0, i + 1);
      if (r1 !== 0) out.push([a, c, b]);
      if (r0 !== 0) out.push([a, d, c]);
    }
  }
  return out;
}

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Shell {
  const v: P3[] = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  const quad = (a: number, b: number, c: number, d: number): Shell => [
    [v[a], v[b], v[c]],
    [v[a], v[c], v[d]],
  ];
  return [...quad(0, 3, 2, 1), ...quad(4, 5, 6, 7), ...quad(0, 1, 5, 4), ...quad(1, 2, 6, 5), ...quad(2, 3, 7, 6), ...quad(3, 0, 4, 7)];
}

/** Seven bars, as on a pocket calculator: top, upper right, lower right, bottom, lower left, upper left, middle. */
const BARS: Record<string, string> = {
  '0': '1111110', '1': '0110000', '2': '1101101', '3': '1111001', '4': '0110011', '5': '1011011', '6': '1011111', '7': '1110000', '8': '1111111', '9': '1111011',
  A: '1110111', B: '0011111', C: '1001110', D: '0111101', '-': '0000001',
};

function glyph(ch: string, x: number, y: number, z: number): Shell[] {
  const on = BARS[ch];
  if (!on) return [];
  const w = DIGIT_W;
  const h = DIGIT_H;
  const s = STROKE;
  const m = h / 2;
  const at: [number, number, number, number][] = [
    [0, h - s, w, h],
    [w - s, m, w, h],
    [w - s, 0, w, m],
    [0, 0, w, s],
    [0, 0, s, m],
    [0, m, s, h],
    [0, m - s / 2, w, m + s / 2],
  ];
  return at.filter((_, i) => on[i] === '1').map(([a, b, c, d]) => box(x + a, y + b, z - 0.3, x + c, y + d, z + 0.7));
}

export const cleanMark = (s: string): string =>
  s
    .toUpperCase()
    .split('')
    .filter((c) => c in BARS)
    .join('')
    .slice(0, 5);

/** How much of the bed one pad needs. */
export function padSize(p: PadSpec): { w: number; d: number } {
  const r = p.foot / 2 + SLACK + WALL;
  const mark = cleanMark(p.mark);
  return { w: 2 * r + (mark ? mark.length * (DIGIT_W + 1.6) + 4 : 0), d: 2 * r };
}

/** The pad standing on z = 0 with its cup facing up, centred on the foot. */
export function padShells(p: PadSpec): Shell[] {
  const t = printedThickness(p.gap);
  const inner = p.foot / 2 + SLACK;
  const outer = inner + WALL;
  const top = t + RIM;
  const ease = 0.8;
  const out: Shell[] = [
    lathe([
      [0, 0],
      [outer - 0.4, 0],
      [outer, 0.4 > t ? t / 2 : 0.4],
      [outer, top - 0.6],
      [outer - 0.6, top],
      [inner + ease, top],
      [inner, top - ease],
      [inner, t],
      [0, t],
    ]),
  ];
  const mark = cleanMark(p.mark);
  if (mark) {
    const long = mark.length * (DIGIT_W + 1.6) + 4;
    const deck = Math.min(1.6, top);
    out.push(box(outer - 1.4, -DIGIT_H / 2 - 2, 0, outer + long, DIGIT_H / 2 + 2, deck));
    [...mark].forEach((c, i) => out.push(...glyph(c, outer + 1.4 + i * (DIGIT_W + 1.6), -DIGIT_H / 2, deck)));
  }
  return out;
}

const move = (s: Shell, dx: number, dy: number): Shell => s.map((t) => t.map(([x, y, z]) => [x + dx, y + dy, z] as const) as unknown as Shell[number]);

/** Rows of pads on a printer bed. Starts another plate when one is full. */
export function plates(pads: readonly PadSpec[], bed = 210, space = 5): Shell[][] {
  const out: Shell[][] = [];
  let now: Shell[] = [];
  let x = 0;
  let y = 0;
  let row = 0;
  for (const p of pads) {
    const { w, d } = padSize(p);
    if (x > 0 && x + w > bed) {
      x = 0;
      y += row + space;
      row = 0;
    }
    if (now.length && y + d > bed) {
      out.push(now);
      now = [];
      x = y = row = 0;
    }
    now.push(...padShells(p).map((s) => move(s, x + d / 2, y + d / 2)));
    x += w + space;
    row = Math.max(row, d);
  }
  if (now.length) out.push(now);
  return out;
}

/** Binary STL: 80 bytes of nothing, a count, then 50 bytes for each triangle. */
export function toStl(shells: readonly Shell[]): ArrayBuffer {
  const n = shells.reduce((a, s) => a + s.length, 0);
  const buf = new ArrayBuffer(84 + n * 50);
  const d = new DataView(buf);
  d.setUint32(80, n, true);
  let at = 84;
  for (const s of shells)
    for (const [a, b, c] of s) {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const nx = u[1] * v[2] - u[2] * v[1];
      const ny = u[2] * v[0] - u[0] * v[2];
      const nz = u[0] * v[1] - u[1] * v[0];
      const l = Math.hypot(nx, ny, nz) || 1;
      [nx / l, ny / l, nz / l, ...a, ...b, ...c].forEach((q, i) => d.setFloat32(at + i * 4, q, true));
      at += 50;
    }
  return buf;
}
