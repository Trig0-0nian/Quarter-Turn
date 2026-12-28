export type Units = 'mm' | 'in';

/** Gaps: tenths of a millimetre, or hundredths of an inch. */
export const gapText = (mm: number, u: Units, digits?: number): string => (u === 'mm' ? mm.toFixed(digits ?? 1) : (mm / 25.4).toFixed(digits ?? 2));
export const degrees = (rad: number): number => (rad * 180) / Math.PI;
export const radians = (deg: number): number => (deg * Math.PI) / 180;

/** Turn an angle into (−180, 180]. */
export function wrapDeg(d: number): number {
  let v = ((d + 180) % 360) - 180;
  if (v <= -180) v += 360;
  return v;
}

export const turnWords = (rad: number): string => {
  const d = Math.round(Math.abs(degrees(rad)));
  return `${d}° ${rad >= 0 ? 'anticlockwise' : 'clockwise'}`;
};
