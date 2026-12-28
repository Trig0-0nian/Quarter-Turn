/**
 * Testing a phone against something of known thickness.
 *
 * Bank cards are made to one size the world over: ISO/IEC 7810 sets them at
 * 0.76 mm thick. Slide k cards under leg A and the wobble goes up by 0.76 k,
 * whatever the floor was like to begin with:
 *
 *     reading = floor + scale × 0.76 k
 *
 * A straight line through the readings gives the floor's own wobble and the
 * phone's scale. How far the readings sit from that line is the honest answer
 * to "how good is it?".
 */
export const CARD_MM = 0.76;

export interface CardReading {
  cards: number;
  w: number;
  se: number;
}

export interface CardFit {
  /** 1 means a millimetre reads as a millimetre. */
  scale: number;
  scaleSe: number;
  /** Wobble of the floor itself, mm. */
  floor: number;
  /** Typical miss of one reading, mm. */
  miss: number;
  worst: number;
  misses: number[];
}

export function fitCards(list: readonly CardReading[], card = CARD_MM): CardFit | null {
  if (new Set(list.map((r) => r.cards)).size < 2) return null;
  let sw = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const r of list) {
    const k = 1 / (r.se * r.se + 0.05 * 0.05);
    const x = r.cards * card;
    sw += k;
    sx += k * x;
    sy += k * r.w;
    sxx += k * x * x;
    sxy += k * x * r.w;
  }
  const det = sw * sxx - sx * sx;
  if (Math.abs(det) < 1e-12) return null;
  const scale = (sw * sxy - sx * sy) / det;
  const floor = (sy - scale * sx) / sw;
  // Misses are counted against true millimetres, not against the fitted scale.
  const free = list.reduce((a, r) => a + (r.w - r.cards * card), 0) / list.length;
  const misses = list.map((r) => r.w - r.cards * card - free);
  const miss = Math.sqrt(misses.reduce((a, m) => a + m * m, 0) / Math.max(1, list.length - 1));
  return { scale, scaleSe: Math.sqrt(sw / det), floor, miss, worst: Math.max(...misses.map(Math.abs)), misses };
}

/** A correction is only worth keeping when the scale is clearly off, and not absurd. */
export function gainFrom(f: CardFit): number {
  const off = Math.abs(f.scale - 1);
  if (off < 2 * f.scaleSe || off < 0.03) return 1;
  return Math.min(1.35, Math.max(0.7, 1 / f.scale));
}
