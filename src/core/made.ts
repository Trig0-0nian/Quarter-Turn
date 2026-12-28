import { Floor } from './floor';
import { createRng, hashSeed } from './rng';

/** A soft hill or dip pushed into a floor by hand. */
export interface Bump {
  readonly k: 'b';
  readonly x: number;
  readonly y: number;
  /** Width of the brush, metres (one sigma). */
  readonly r: number;
  readonly mm: number;
}

/** A break in the floor: one side of a line stands higher than the other. */
export interface Cut {
  readonly k: 's';
  readonly x: number;
  readonly y: number;
  /** Direction of the line, radians. */
  readonly a: number;
  readonly mm: number;
}

export type Edit = Bump | Cut;

export const MAX_EDITS = 160;
/** No floor grows past this, however long someone pushes. */
export const DEEPEST = 15;
const HALF = 1.95;
const N = 131;
const CELL = (2 * HALF) / (N - 1);
/** How far a cut runs each way from its middle, and how far from the line it fades out. */
const REACH = 0.62;
const FADE = 0.34;

const clampInt = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(v)));

let serial = 0;

/**
 * A floor somebody made with their hands.
 *
 * Bumps are added to a grid, so pushing costs the same after a hundred strokes
 * as after one. Heights between grid points come from a smooth cubic patch.
 * Cuts are kept exact, because a cut is the one thing the proof cannot survive.
 */
export class MadeFloor extends Floor {
  private readonly g = new Float64Array(N * N);
  private readonly cuts: Cut[] = [];

  constructor(edits: readonly Edit[] = []) {
    super('slab', 2_000_000 + ++serial);
    for (const e of edits) this.add(e);
  }

  add(e: Edit): void {
    this.version++;
    if (e.k === 's') {
      this.cuts.push(e);
      return;
    }
    const { g } = this;
    const reach = e.r * 3.6;
    const i0 = Math.max(0, Math.floor((e.x - reach + HALF) / CELL));
    const i1 = Math.min(N - 1, Math.ceil((e.x + reach + HALF) / CELL));
    const j0 = Math.max(0, Math.floor((e.y - reach + HALF) / CELL));
    const j1 = Math.min(N - 1, Math.ceil((e.y + reach + HALF) / CELL));
    const k = 1 / (2 * e.r * e.r);
    for (let j = j0; j <= j1; j++) {
      const dy = -HALF + j * CELL - e.y;
      for (let i = i0; i <= i1; i++) {
        const dx = -HALF + i * CELL - e.x;
        g[j * N + i] += e.mm * Math.exp(-(dx * dx + dy * dy) * k);
      }
    }
  }

  override h(x: number, y: number): number {
    const u = Math.min(N - 3.0001, Math.max(1, (x + HALF) / CELL));
    const v = Math.min(N - 3.0001, Math.max(1, (y + HALF) / CELL));
    const i = u | 0;
    const j = v | 0;
    const fx = u - i;
    const fy = v - j;
    const { g } = this;
    let z = 0;
    const x2 = fx * fx;
    const x3 = x2 * fx;
    const a0 = -0.5 * x3 + x2 - 0.5 * fx;
    const a1 = 1.5 * x3 - 2.5 * x2 + 1;
    const a2 = -1.5 * x3 + 2 * x2 + 0.5 * fx;
    const a3 = 0.5 * x3 - 0.5 * x2;
    const y2 = fy * fy;
    const y3 = y2 * fy;
    const b = [-0.5 * y3 + y2 - 0.5 * fy, 1.5 * y3 - 2.5 * y2 + 1, -1.5 * y3 + 2 * y2 + 0.5 * fy, 0.5 * y3 - 0.5 * y2];
    for (let m = 0; m < 4; m++) {
      const q = (j - 1 + m) * N + i;
      z += b[m] * (a0 * g[q - 1] + a1 * g[q] + a2 * g[q + 1] + a3 * g[q + 2]);
    }
    z = DEEPEST * Math.tanh(z / DEEPEST);
    for (const c of this.cuts) z += cutHeight(c, x, y);
    return z;
  }

  get lines(): readonly Cut[] {
    return this.cuts;
  }
}

function cutHeight(c: Cut, x: number, y: number): number {
  const dx = x - c.x;
  const dy = y - c.y;
  const along = dx * Math.cos(c.a) + dy * Math.sin(c.a);
  const off = -dx * Math.sin(c.a) + dy * Math.cos(c.a);
  const end = Math.abs(along) / REACH;
  if (end >= 1) return 0;
  const t = 1 - end * end;
  return (c.mm / 2) * Math.sign(off) * t * t * Math.exp(-(off * off) / (2 * FADE * FADE));
}
export const cutReach = REACH;

// ---- floors to start from ----------------------------------------------------

export type StartId = 'hills' | 'saddle' | 'flat';
export const STARTS: readonly { id: StartId; name: string }[] = [
  { id: 'hills', name: 'Hills' },
  { id: 'saddle', name: 'Saddle' },
  { id: 'flat', name: 'Flat' },
];

export function startEdits(id: StartId, seed: number): Edit[] {
  if (id === 'flat') return [];
  const r = createRng(hashSeed('made', id, seed));
  if (id === 'saddle') {
    const a = r.range(0.2, 0.7);
    return [0, 1, 2, 3].map((i) => snap({ k: 'b', x: 0.52 * Math.cos(a + (i * Math.PI) / 2), y: 0.52 * Math.sin(a + (i * Math.PI) / 2), r: 0.3, mm: i % 2 ? -5 : 5 }));
  }
  return Array.from({ length: 9 }, () => snap({ k: 'b', x: r.range(-0.95, 0.95), y: r.range(-0.95, 0.95), r: r.range(0.2, 0.42), mm: r.range(-7, 8) }));
}

// ---- floors in a link ----------------------------------------------------------

/** Round an edit to what a link can carry, so the sender and the receiver stand on the same floor. */
export function snap(e: Edit): Edit {
  const x = clampInt((e.x + 1.27) * 100, 0, 254) / 100 - 1.27;
  const y = clampInt((e.y + 1.27) * 100, 0, 254) / 100 - 1.27;
  const mm = clampInt(e.mm * 100, -3200, 3200) / 100;
  if (e.k === 'b') return { k: 'b', x, y, r: clampInt(e.r * 100, 4, 120) / 100, mm };
  const turn = ((e.a % Math.PI) + Math.PI) % Math.PI;
  // Turning a cut round by half swaps which side is high.
  const flips = Math.round((e.a - turn) / Math.PI) % 2 !== 0;
  return { k: 's', x, y, a: (clampInt((turn / Math.PI) * 120, 0, 119) * Math.PI) / 120, mm: flips ? -mm : mm };
}

const toB64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s: string): Uint8Array => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Five bytes an edit. A floor of forty strokes is shorter than most web addresses. */
export function packEdits(list: readonly Edit[]): string {
  const b = new Uint8Array(list.length * 5);
  list.forEach((raw, i) => {
    const e = snap(raw);
    const mm = Math.round(e.mm * 100) + 32768;
    b[i * 5] = e.k === 'b' ? Math.round(e.r * 100) : 128 + Math.round((e.a / Math.PI) * 120);
    b[i * 5 + 1] = Math.round((e.x + 1.27) * 100);
    b[i * 5 + 2] = Math.round((e.y + 1.27) * 100);
    b[i * 5 + 3] = mm >> 8;
    b[i * 5 + 4] = mm & 255;
  });
  return toB64(b);
}

/** Null when the text is not a floor. */
export function unpackEdits(s: string): Edit[] | null {
  let b: Uint8Array;
  try {
    b = fromB64(s);
  } catch {
    return null;
  }
  if (b.length % 5 || b.length / 5 > MAX_EDITS) return null;
  const out: Edit[] = [];
  for (let i = 0; i < b.length; i += 5) {
    const x = b[i + 1] / 100 - 1.27;
    const y = b[i + 2] / 100 - 1.27;
    const mm = (b[i + 3] * 256 + b[i + 4] - 32768) / 100;
    if (Math.abs(mm) > 32) return null;
    if (b[i] >= 128) {
      if (b[i] > 247) return null;
      out.push({ k: 's', x, y, a: ((b[i] - 128) * Math.PI) / 120, mm });
    } else {
      if (b[i] < 4 || b[i] > 120) return null;
      out.push({ k: 'b', x, y, r: b[i] / 100, mm });
    }
  }
  return out;
}
