/**
 * Find a still spot with no sensor and no numbers.
 *
 * Mark one corner that moves. After every turn, say which moves now: the marked
 * corner, its neighbour, or neither. "Marked" and "neighbour" are the two signs of
 * w, so one of each brackets a zero, and halving the bracket closes on it.
 */
export type Answer = 'mark' | 'next' | 'none';

/** Degrees turned at a time until the other pair of corners takes over. */
export const STEP = 30;
/** Hands cannot place a table much better than this, in degrees. */
export const FINE = 2;

export interface Look {
  readonly at: number;
  readonly said: Answer;
}

export interface Hunt {
  readonly looks: readonly Look[];
  /** The furthest angle where the marked corner still moved. */
  readonly lo: number;
  /** The nearest angle where its neighbour moved, once there is one. */
  readonly hi: number | null;
  /** Where the table stands now, degrees anticlockwise from the start. */
  readonly at: number;
  readonly state:
    | { readonly k: 'turn'; readonly to: number }
    | { readonly k: 'still' }
    | { readonly k: 'close'; readonly to: number; readonly within: number }
    | { readonly k: 'lost' };
}

/** How far a still spot can be: a quarter turn for legs in a square, a half turn otherwise. */
export const reach = (square: boolean): number => (square ? 90 : 180);

/** Everything follows from the answers so far, so taking one back is just dropping it. */
export function hunt(answers: readonly Answer[], span: number): Hunt {
  const looks: Look[] = [];
  let lo = 0;
  let hi: number | null = null;
  let at = 0;
  let to = STEP;
  for (const said of answers) {
    at = to;
    looks.push({ at, said });
    if (said === 'none') return { looks, lo, hi, at, state: { k: 'still' } };
    if (said === 'mark') lo = at;
    else hi = at;
    if (hi === null) {
      if (at >= span) return { looks, lo, hi, at, state: { k: 'lost' } };
      to = Math.min(span, at + STEP);
    } else {
      to = (lo + hi) / 2;
      if (hi - lo <= FINE) return { looks, lo, hi, at, state: { k: 'close', to, within: (hi - lo) / 2 } };
    }
  }
  return { looks, lo, hi, at, state: { k: 'turn', to } };
}

/** A turn in words a person can do without a protractor: the minute hand moves 6° a minute. */
export function clockWords(deg: number): string {
  const minutes = Math.round(Math.abs(deg) / 6);
  if (minutes <= 0) return 'a tiny nudge';
  if (minutes === 1) return 'one minute on a clock face';
  return `${minutes} minutes on a clock face`;
}
